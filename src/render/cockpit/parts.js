/**
 * parts.js — 戰機座艙的共用零件：控制面板、警告燈、遮光罩、桿、油門、攻角指示燈、後視鏡
 *
 * 只提供「零件」；每款機型用哪些零件、放在哪裡，由 usFighters.js 與 euroLayouts.js 各自決定。
 * 面板文字為貼圖，開關與旋鈕為立體零件，CockpitKit.finish() 會把靜態零件合併繪製。
 */
import * as THREE from 'three';

const UP = Math.PI / 2;
const DEG = Math.PI / 180;

/* ───────── 面板 ───────── */

const LEGEND = '#dfe4e2';
function text(g, s, x, y, size, max, color = LEGEND, weight = 700) {
  g.fillStyle = color; g.font = `${weight} ${size}px "Arial Narrow",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const lines = s.split('|'); lines.forEach((v, i) => g.fillText(v, x, y + (i - (lines.length - 1) / 2) * size * 1.02, max));
}

/**
 * 控制面板。rows 為二維陣列；每格的開頭字元決定控制元件，'|' 換行：
 *   '^' 撥動開關、'!' 紅色護蓋開關、'○' 旋鈕、'◎' 大旋鈕、'●' 亮燈鍵、'=' 數字窗、'#' 標題、'*' 熄滅的告示燈、其他為按鍵、'' 空白
 * o: { rx, ry, face 面板色, title 下緣標題, key 按鍵色 }
 */
export function panel(k, w, h, rows, at, o = {}) {
  const S = Math.min(1500, 720 / Math.max(w, h)), c = document.createElement('canvas'), W = (c.width = Math.round(w * S)), H = (c.height = Math.round(h * S)), g = c.getContext('2d');
  const face = o.face ?? '#4a5155', margin = 0.0035 * S, foot = o.title ? 0.009 * S : 0, rh = (H - margin * 2 - foot) / rows.length;
  g.fillStyle = face; g.fillRect(0, 0, W, H);
  const shade = g.createLinearGradient(0, 0, 0, H); shade.addColorStop(0, 'rgba(255,255,255,.07)'); shade.addColorStop(1, 'rgba(0,0,0,.12)'); g.fillStyle = shade; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 0.0016 * S; g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 0.0007 * S; g.strokeRect(0.002 * S, 0.002 * S, W - 0.004 * S, H - 0.004 * S);
  if (w > 0.05 && h > 0.035) for (const X of [0.0045 * S, W - 0.0045 * S]) for (const Y of [0.0045 * S, H - 0.0045 * S]) {      // 快拆螺絲
    g.fillStyle = '#8b9295'; g.beginPath(); g.arc(X, Y, 0.0021 * S, 0, 7); g.fill(); g.strokeStyle = '#1b1e20'; g.lineWidth = 0.0007 * S; g.beginPath(); g.moveTo(X - 0.0015 * S, Y - 0.001 * S); g.lineTo(X + 0.0015 * S, Y + 0.001 * S); g.stroke();
  }
  if (o.title) text(g, o.title, W / 2, H - margin - foot * 0.42, 0.0062 * S, W * 0.8);
  const node = new THREE.Group(); node.position.set(...at); node.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ'); k.group.add(node);
  const metal = k.mat(0xb4babd, 0.35, 0.6), black = k.mat(0x0f1112, 0.7), white = k.mat(0xe8ebea, 0.6), red = k.mat(0xa3231b, 0.6);
  rows.forEach((row, j) => {
    const cw = (W - margin * 2) / row.length;
    row.forEach((raw, i) => {
      if (!raw) return;
      const kind = '^!○◎●=#*'.includes(raw[0]) ? raw[0] : '', s = kind ? raw.slice(1) : raw, X = margin + i * cw, Y = margin + j * rh, cx = X + cw / 2, q = Math.min(cw, rh), mx = (cx / S) - w / 2, size = Math.min(rh * 0.24, 0.0058 * S, cw * 0.36);
      const my = (v) => h / 2 - v / S;
      if (kind === '#') { text(g, s, cx, Y + rh / 2, Math.min(rh * 0.6, 0.0062 * S), cw * 0.94); return; }
      if (kind === '=') { g.fillStyle = '#050607'; g.fillRect(X + cw * 0.08, Y + rh * 0.18, cw * 0.84, rh * 0.64); text(g, s, cx, Y + rh * 0.52, Math.min(rh * 0.48, cw * 0.26), cw * 0.78, '#8dff9a'); return; }
      if (kind === '*') { g.fillStyle = '#101314'; g.fillRect(X + cw * 0.05, Y + rh * 0.1, cw * 0.9, rh * 0.8); text(g, s, cx, Y + rh * 0.52, Math.min(rh * 0.36, 0.0055 * S), cw * 0.82, '#596064'); return; }
      if (kind === '○' || kind === '◎') {
        const R = Math.min(q * (kind === '◎' ? 0.34 : 0.27), (kind === '◎' ? 0.0125 : 0.0085) * S), y = Y + rh * 0.43;
        g.strokeStyle = LEGEND; g.lineWidth = Math.max(1, 0.0006 * S);
        for (let a = -140; a <= 140; a += 40) { const n = Math.sin(a * DEG), m = -Math.cos(a * DEG); g.beginPath(); g.moveTo(cx + n * R * 1.18, y + m * R * 1.18); g.lineTo(cx + n * R * 1.42, y + m * R * 1.42); g.stroke(); }
        g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.arc(cx, y + R * 0.12, R * 1.1, 0, 7); g.fill();
        text(g, s, cx, Y + rh * 0.9, size, cw * 0.96);
        const r = R / S, turn = ((i * 7 + j * 5) % 7 - 3) * 0.42;
        k.add(new THREE.CylinderGeometry(r * 0.88, r, 0.011, 14), black, mx, my(y), 0.0055, UP, 0, 0, node);
        k.box(r * 0.16, r * 1.5, 0.0012, white, mx, my(y), 0.0114, 0, 0, turn, node);
        return;
      }
      if (kind === '^' || kind === '!') {
        const y = Y + rh * 0.4;
        g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(cx, y, Math.min(q * 0.2, 0.0055 * S), 0, 7); g.fill();
        text(g, s, cx, Y + rh * (s.includes('|') ? 0.84 : 0.9), s.includes('|') ? size * 0.82 : size, cw * 0.96);
        const u = (i + j) % 3 === 0 ? -1 : 1;
        if (kind === '!') { k.box(Math.min(0.013, cw / S * 0.7), Math.min(0.022, rh / S * 0.5), 0.011, red, mx, my(y - rh * 0.06), 0.0055, 0, 0, 0, node); return; }
        k.add(new THREE.CylinderGeometry(0.0042, 0.0046, 0.005, 8), metal, mx, my(y), 0.0025, UP, 0, 0, node);
        k.add(new THREE.CylinderGeometry(0.0026, 0.0016, 0.015, 7), metal, mx, my(y) + u * 0.004, 0.0105, UP - u * 0.5, 0, 0, node);
        return;
      }
      // 按鍵：斜邊與陰影
      const lit = kind === '●', x0 = X + cw * 0.08, y0 = Y + rh * 0.1, ww = cw * 0.84, hh = rh * 0.8, r = q * 0.08;
      g.fillStyle = '#0a0c0d'; g.beginPath(); g.roundRect(x0, y0, ww, hh, r); g.fill();
      g.fillStyle = o.key ?? '#23282b'; g.beginPath(); g.roundRect(x0 + ww * 0.04, y0 + hh * 0.04, ww * 0.92, hh * 0.86, r); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = Math.max(1, 0.0006 * S); g.beginPath(); g.moveTo(x0 + ww * 0.08, y0 + hh * 0.07); g.lineTo(x0 + ww * 0.92, y0 + hh * 0.07); g.stroke();
      text(g, s, cx, Y + rh * 0.49, Math.min(rh * 0.34, cw * 0.32, 0.009 * S) / (s.includes('|') ? 1.35 : 1), ww * 0.84, lit ? '#7dffb0' : '#eef2f1');
    });
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.3 });
  k.owned.push(tex, m);
  k.add(new THREE.PlaneGeometry(w, h), m, 0, 0, 0, 0, 0, 0, node);
  k.box(w, h, 0.012, k.mat(new THREE.Color(face).getHex(), 0.85), 0, 0, -0.0065, 0, 0, 0, node);
  return node;
}

/**
 * 側台：由前往後排列多塊快拆面板。list 為 [長度, 標題, rows]；side -1 左、1 右
 * o: { x 中心, y 上緣, z 起點, w 寬, face }
 */
export function sideConsole(k, side, { x, y, z, w, face }, list) {
  let at = z;
  for (const [len, title, rows] of list) {
    if (rows) panel(k, w, len - 0.004, rows, [side * x, y + 0.004, at + len / 2], { rx: -UP, face, title });
    at += len;
  }
}

/** 警告燈列：grid 為 [文字, 色 r|a|g|b, (t, s) => 是否亮] 的二維陣列；熄滅時仍看得到暗字 */
export function lamps(k, w, h, grid, at, o = {}) {
  const rows = grid.length, S = Math.min(2200, 760 / Math.max(w, h * 2)), c = document.createElement('canvas'), W = (c.width = Math.round(w * S)), H = Math.round(h * S), g = c.getContext('2d'); c.height = H * 2;
  const COLOR = { r: '#ff3b2e', a: '#ffb52e', g: '#5cff8f', b: '#7fc8ff' };
  const node = new THREE.Group(); node.position.set(...at); node.rotation.set(o.rx ?? 0, o.ry ?? 0, 0, 'YXZ'); node.userData.live = true; k.group.add(node);
  g.fillStyle = '#090b0c'; g.fillRect(0, 0, W, H * 2);
  const live = [];
  grid.forEach((row, j) => row.forEach((cell, i) => {
    if (!cell) return;
    const [label, color, on] = cell, cw = W / row.length, ch = H / rows, x = i * cw, y = j * ch, p = Math.min(cw, ch) * 0.07, size = Math.min(ch * 0.44, cw * 0.36) / (label.includes('|') ? 1.3 : 1);
    g.fillStyle = '#191d1f'; g.fillRect(x + p, y + p, cw - p * 2, ch - p * 2); text(g, label, x + cw / 2, y + ch * 0.52, size, cw * 0.84, '#4d5558');
    if (o.solid) { g.fillStyle = COLOR[color]; g.fillRect(x + p, H + y + p, cw - p * 2, ch - p * 2); text(g, label, x + cw / 2, H + y + ch * 0.52, size, cw * 0.84, '#101010'); } else { g.fillStyle = '#14181a'; g.fillRect(x + p, H + y + p, cw - p * 2, ch - p * 2); text(g, label, x + cw / 2, H + y + ch * 0.52, size, cw * 0.84, COLOR[color]); }
    live.push([x / W, y / H, cw / W, ch / H, on]);
  }));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const m = new THREE.MeshBasicMaterial({ map: tex }); k.owned.push(tex, m);
  const quad = (u, v, a, b, lit, z) => {
    const q = new THREE.PlaneGeometry(w * a, h * b), uv = q.attributes.uv;
    for (let n = 0; n < 4; n++) uv.setXY(n, u + uv.getX(n) * a, 1 - ((lit ? 1 : 0) + v + (1 - uv.getY(n)) * b) / 2);
    return k.add(q, m, (u + a / 2 - 0.5) * w, (0.5 - v - b / 2) * h, z, 0, 0, 0, node);
  };
  quad(0, 0, 1, 1, false, 0.001);
  for (const [u, v, a, b, on] of live) { const q = quad(u, v, a, b, true, 0.002); q.visible = false; k.moving.push((t, s) => { q.visible = !!on(t, s); }); }
  k.box(w + 0.006, h + 0.006, 0.01, k.mat(0x15181a, 0.8), 0, 0, -0.0052, 0, 0, 0, node);
  return node;
}

/** 常用的警告條件 */
export const ON = {
  never: () => false, always: () => true,
  down: (t) => t.gear > 0.99, transit: (t) => t.gear > 0.01 && t.gear < 0.99, brake: (t) => t.airbrake > 0.05,
  master: (t, s) => ON.fuel(t, s) || t.fcsMode !== 'NORMAL' || Object.values(t.warnings).some(Boolean),
  fuel: (t, s) => t.fuel / s.config.mass.maxFuel < 0.12, engine: (t) => !!t.warnings.flameout, fire: (t) => t.crashed,
  fcs: (t) => t.fcsMode !== 'NORMAL', stall: (t) => t.warnings.stall, config: (t) => t.warnings.gearOverspeed || t.warnings.flapOverspeed, flaps: (t) => t.flaps > 0.05,
  locked: (t, s) => Object.values(s.range?.locks ?? {}).some((v) => v >= 1), bay: (t, s) => (s.range?.weapons.openness ?? 0) > 0.02, refuel: (t, s) => !!s.refuel?.connected, ready: (t, s) => !!s.refuel && !s.refuel.connected,
};

/** 起落架三燈：前輪在上、主輪在下 */
export const gearLamps = (k, w, h, at, o) => lamps(k, w, h, [[['NOSE', 'g', ON.down]], [['LEFT', 'g', ON.down], ['RIGHT', 'g', ON.down]]], at, o);

/* ───────── 遮光罩與儀表板輪廓 ───────── */

/**
 * 遮光罩：後緣為儀表板上方的唇緣，往前收窄到風擋根部
 * o: { half 後緣半寬, front 前緣半寬, y 唇緣高度, z0 後, z1 前, crown 中央隆起, drop 兩側下垂, power 截面方正程度, nose 前緣高度變化, brow 唇緣中央上拱 }
 */
export function glareshield(k, o, material) {
  const N = 14, M = 28, pos = [], idx = [], brow = o.brow ?? 0, P = o.power ?? 2.4;
  const point = (i, j, under = 0) => {
    const v = i / N, u = (j / M) * 2 - 1, half = o.half + (o.front - o.half) * v ** 1.2, a = 1 - Math.abs(u) ** P;
    const rise = Math.sin(Math.min(1, v * 1.6) * UP);
    return [u * half, o.y + brow * a * (1 - v) + o.crown * a * rise - (o.drop ?? 0.03) * (1 - a) + (o.nose ?? 0) * v - under, o.z0 + (o.z1 - o.z0) * v];
  };
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) pos.push(...point(i, j));
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + 1, c = a + M + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  // 唇緣：向下捲 18 mm，底面往前收
  const base = pos.length / 3;
  for (let j = 0; j <= M; j++) { pos.push(...point(0, j)); pos.push(...point(0, j, o.lip ?? 0.016)); const q = point(1, j, (o.lip ?? 0.016) + 0.004); pos.push(q[0], q[1], q[2] - 0.05); }
  for (let j = 0; j < M; j++) { const a = base + j * 3, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1, a + 1, a + 2, b + 1, b + 1, a + 2, b + 2); }
  // 遮光罩與儀表板之間的隔板，擋住往前看穿的縫隙
  const wall = pos.length / 3;
  for (let j = 0; j <= M; j++) { const q = point(1, j, 0.004), z = o.z0 - 0.075; pos.push(q[0] * 0.99, q[1], z, q[0] * 0.99, o.y - 0.3, z); }
  for (let j = 0; j < M; j++) { const a = wall + j * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, (_, i) => [pos[i * 3] * 6, pos[i * 3 + 2] * 6]).flat(), 2));
  const m = material.clone(); m.side = THREE.DoubleSide; k.owned.push(m);
  return k.add(g, m);
}

/** 平板：right 為右半輪廓（由上往下），左側鏡射 */
export function plate(k, right, depth, material, at = [0, 0, 0]) {
  const pts = [...right, ...right.slice().reverse().map(([x, y]) => [-x, y])].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 });
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 4);
  return k.add(g, material, at[0], at[1], at[2] - depth - 0.003);
}

/** HUD 投影器：遮光罩上的機座與朝上的鏡頭；[x, y, z] 為鏡頭中心 */
export function projector(k, w, d, h, [x, y, z], material, tilt = 0.16) {
  k.frame([x, y, z], { rx: tilt }, () => {
    k.box(w, h, d, material, 0, -h / 2, 0);
    k.box(w * 0.86, 0.006, d * 0.72, k.mat(0x060809, 0.9), 0, 0.001, 0);
    k.box(w * 0.78, 0.004, d * 0.6, k.mat(0x1c4a3e, 0.05, 0.4, 0.22), 0, 0.0035, 0);
  });
}

/* ───────── 艙罩框 ───────── */

/** 艙罩弓形框：扁平截面，回傳取點函式供後視鏡、羅盤定位 */
export function bow(k, { z, half, y0, y1, w = 0.035, d = 0.022, rake = 0.1, power = 0.8 }, material) {
  const at = (a) => new THREE.Vector3(Math.cos(a) * half, y0 + (y1 - y0) * Math.sin(a) ** power, z + rake * Math.sin(a));
  const N = 48, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI, p = at(a), e = 0.01, t = at(Math.min(Math.PI, a + e)).sub(at(Math.max(0, a - e))).normalize(), n = new THREE.Vector3(-t.y, t.x, 0).normalize();
    for (const [u, v] of [[0, -1], [0, 1], [1, 1], [1, -1]]) pos.push(p.x + n.x * d * u, p.y + n.y * d * u, p.z + (v * w) / 2);
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < 4; j++) { const a = i * 4 + j, b = i * 4 + ((j + 1) % 4), c = a + 4, e = b + 4; idx.push(a, b, c, b, e, c); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g = g.toNonIndexed(); g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 2).fill(0.3), 2));
  const m = material.clone(); m.side = THREE.DoubleSide; k.owned.push(m);
  k.add(g, m);
  return at;
}
/** 弓形框上的後視鏡；angles 為弧度，0 為右下、π/2 為頂端 */
export function mirrors(k, at, angles, w = 0.09, h = 0.04) {
  const glass = k.mat(0xa9bccb, 0.12, 0.85, 0.12), rim = k.mat(0x17191b, 0.7);
  for (const a of angles) {
    const p = at(a), side = Math.cos(a);
    k.frame([p.x * 0.93, p.y - 0.026 * Math.sin(a) - 0.004, p.z + 0.03], { rz: (a - UP) * 0.62, rx: 0.12, ry: -side * 0.35 }, () => { k.box(w, h, 0.012, rim); k.box(w - 0.008, h - 0.008, 0.002, glass, 0, 0, 0.007); });
  }
}
/** 備用磁羅盤，掛在弓形框內側；p 為 bow() 回傳函式取得的點 */
export function compass(k, p) {
  const x = p.x * 0.9, y = p.y, z = p.z + 0.02;
  k.box(0.046, 0.05, 0.04, k.mat(0x111314, 0.7), x, y, z);
  k.screen(0.036, 0.02, 1700, (c, w, h, t) => {
    c.fillStyle = '#0b0d0e'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8ecea'; c.strokeStyle = '#e8ecea'; c.lineWidth = 1.2; c.font = `700 ${h * 0.46}px Arial`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let d = Math.ceil((t.heading - 40) / 10) * 10; d < t.heading + 40; d += 10) { const X = w / 2 + (d - t.heading) * w / 70, v = ((d % 360) + 360) % 360; c.beginPath(); c.moveTo(X, h * 0.66); c.lineTo(X, h * 0.9); c.stroke(); if (v % 30 === 0) c.fillText(v % 90 ? v / 10 : 'NESW'[v / 90], X, h * 0.34); }
    c.fillStyle = '#ff5a3c'; c.fillRect(w / 2 - 0.8, 0, 1.6, h);
  }, [x, y, z + 0.021], { bezel: 0 });
}
/** 攻角指示燈：上紅（攻角過大）、中綠圈（正常）、下黃（攻角過小），起落架放下時亮；approach 為進場攻角（度） */
export function aoaIndexer(k, at, approach, ry = 0) {
  const show = (f) => (t) => t.gear > 0.99 && !t.onGround && f(t.alpha - approach);
  lamps(k, 0.017, 0.056, [[['∨', 'r', show((d) => d > 1)]], [['○', 'g', show((d) => Math.abs(d) <= 2)]], [['∧', 'a', show((d) => d < -1)]]], at, { ry });
}

/* ───────── 操縱裝置 ───────── */

/** 握把：主體前傾，頂端有帽狀開關，前有扳機，下有小指拉柄；原點在握把底部 */
function grip(k, node, material, S = 1) {
  const dark = k.mat(0x24282a, 0.6), red = k.mat(0xb52a1e, 0.45), g = new THREE.Group(); g.scale.setScalar(S); g.rotation.x = -0.14; node.add(g);
  const profile = [[0.026, 0], [0.024, 0.012], [0.0185, 0.026], [0.0195, 0.05], [0.021, 0.07], [0.018, 0.09], [0.021, 0.104], [0.024, 0.118], [0.021, 0.13], [0.001, 0.134]].map(([r, y]) => new THREE.Vector2(r, y));
  k.add(new THREE.LatheGeometry(profile, 16).scale(0.86, 1, 1.12), material, 0, 0, 0, 0, 0, 0, g);
  k.box(0.046, 0.026, 0.044, material, 0, 0.118, -0.004, 0.28, 0, 0, g);
  k.cyl(0.0062, 0.01, dark, 0, 0.137, -0.004, 0.28, 0, 0, g);                                        // 配平帽
  k.cyl(0.0052, 0.01, dark, 0.014, 0.13, 0.013, 0.8, 0, 0, g);
  k.cyl(0.005, 0.008, red, -0.014, 0.132, 0.01, 0.8, 0, 0, g);                                       // 投放鈕
  k.box(0.009, 0.026, 0.008, dark, 0, 0.092, -0.027, 0.2, 0, 0, g);                                  // 扳機
  k.box(0.012, 0.03, 0.006, dark, 0, 0.03, -0.026, -0.22, 0, 0, g);                                  // 小指拉柄
  return g;
}
/** 中央桿：由地板的防塵套升起，握把約在大腿高度 */
export function centreStick(k, [x, y, z], height, material, gain = 0.2) {
  const n = k.mover([x, y, z], (o, t, s) => { o.rotation.set(s.input.pitch * gain, 0, -s.input.roll * gain); });
  k.cyl(0.011, height, k.mat(0x2b3033, 0.5, 0.4), 0, height / 2, 0, 0, 0, 0, n);
  const top = new THREE.Group(); top.position.y = height - 0.01; n.add(top); k.grips.right = { node: grip(k, top, material), root: k.group, kind: 'stick' };
  k.add(new THREE.CylinderGeometry(0.02, 0.085, height * 0.36, 20), k.mat(0x0f1112, 0.98), x, y + height * 0.18, z);
}
/** 側桿：裝在右側台，行程由 gain 決定（F-16、F-22 為力感式，幾乎不動） */
export function sideStick(k, [x, y, z], material, gain, { rest = 0.16, lean = 0.1 } = {}) {
  const n = k.mover([x, y, z], (o, t, s) => { o.rotation.set(s.input.pitch * gain, 0, -s.input.roll * gain + lean); });
  k.cyl(0.013, 0.03, k.mat(0x2b3033, 0.5, 0.4), 0, 0.012, 0, 0, 0, 0, n);
  const top = new THREE.Group(); top.position.y = 0.02; n.add(top); k.grips.right = { node: grip(k, top, material, 0.98), root: k.group, kind: 'stick' };
  k.add(new THREE.CylinderGeometry(0.03, 0.044, 0.02, 20), k.mat(0x0f1112, 0.98), x, y + 0.006, z);
  if (rest) { k.box(0.085, 0.028, 0.2, k.mat(0x191c1e, 0.98), x + 0.004, y + 0.045, z + rest, 0.06); k.box(0.05, 0.045, 0.16, k.mat(0x2b3033, 0.8), x + 0.004, y + 0.014, z + rest); }
}
/**
 * 油門握把。o: { count 支數, slide 直線滑動（否則為弧形擺動）, travel, style 'twin' 直立雙握把 | 'single' 單握把 | 'pad' F-35 的寬扁握把 }
 */
export function throttle(k, [x, y, z], material, o) {
  const dark = k.mat(0x24282a, 0.6), metal = k.mat(0x777f85, 0.4, 0.6), T = o.travel ?? 0.15, n = o.count ?? 1, w = o.style === 'pad' ? 0.075 : n > 1 ? 0.036 : 0.05, held = [];
  k.grips.left = { node: held, root: k.group, ...(o.style === 'pad' ? { kind: 'rest', offset: [0, 0.018, 0.008] } : { kind: 'rest', offset: [0, 0.068, 0.012], tilt: [-0.25, 0, 0] }) };
  k.box(w * n + 0.026, 0.016, T + 0.13, k.mat(0x15181a, 0.9), x, y + 0.004, z);
  for (let i = 0; i < n; i++) {
    const X = x + (i - (n - 1) / 2) * (w + 0.003), side = n === 1 ? 0 : i ? 1 : -1;
    k.box(0.007, 0.002, T + 0.06, k.mat(0x050606, 1), X, y + 0.0125, z);
    const m = k.mover([X, y, z], (q, t, s) => {
      const v = s.input.throttle + t.afterburner * 0.18;
      if (o.slide) q.position.z = z + T * (0.5 - v * 0.86); else q.rotation.x = 0.36 - v * 0.62;
    });
    const h = o.slide ? 0.035 : 0.075;
    k.box(0.007, h, 0.018, metal, 0, h / 2, 0, 0, 0, 0, m);
    const g = new THREE.Group(); g.position.y = h; m.add(g); held.push(g);
    if (o.style === 'pad') { k.add(new THREE.SphereGeometry(0.05, 20, 12).scale(0.8, 0.52, 1.15), material, 0, 0.012, 0, 0.1, 0, 0, g); for (const [a, b] of [[-0.02, -0.03], [0.004, -0.036], [0.024, -0.02], [0.03, 0.01]]) k.cyl(0.0055, 0.01, dark, a, 0.036, b, -0.3, 0, 0, g); continue; }
    k.add(new THREE.CapsuleGeometry(w * 0.42, 0.055, 6, 14).scale(1, 1, 1.25), material, 0, 0.032, 0, -0.18, 0, 0, g);
    k.box(w * 0.92, 0.03, 0.046, material, 0, 0.066, -0.006, -0.3, 0, 0, g);
    if (side >= 0) { k.cyl(0.0055, 0.01, dark, side * 0.004 + w * 0.5, 0.066, -0.012, 0, 0, UP, g); k.cyl(0.0055, 0.01, dark, w * 0.5, 0.05, 0.006, 0, 0, UP, g); k.box(0.006, 0.014, 0.012, dark, w * 0.5, 0.03, 0, 0, 0, 0, g); }
    k.cyl(0.0055, 0.008, dark, 0, 0.082, -0.01, -0.3, 0, 0, g);
  }
}

/** 腳舵踏板：吊掛式，含上方連桿 */
export function rudderPedals(k, y, z, material, gap = 0.13) {
  for (const s of [-1, 1]) {
    const n = k.mover([s * gap, y, z], (o, t, q) => { o.position.z = z + s * q.input.yaw * -0.05; });
    k.box(0.095, 0.15, 0.014, material, 0, 0, 0, -0.35, 0, 0, n);
    for (let i = 0; i < 4; i++) k.box(0.085, 0.006, 0.008, k.mat(0x0f1112, 0.9), 0, -0.05 + i * 0.033, 0.012 + (0.05 - i * 0.033) * 0.33, -0.35, 0, 0, n);
    k.box(0.02, 0.2, 0.02, k.mat(0x5d656a, 0.5, 0.4), 0, 0.14, -0.05, -0.3, 0, 0, n);
  }
}

/** 彈射拉環：'centre' 兩腿之間的黃黑拉環、'sides' 座椅兩側的手柄 */
export function ejection(k, kind, [x, y, z]) {
  const yellow = k.mat(0xe2b714, 0.6), black = k.mat(0x111111, 0.7), ring = (X, Y, Z, ry, rx) => {
    for (let i = 0; i < 8; i++) k.add(new THREE.TorusGeometry(0.036, 0.0085, 8, 5, Math.PI / 4), i % 2 ? black : yellow, X, Y, Z, rx, ry, (i * Math.PI) / 4);
  };
  if (kind === 'centre') ring(x, y, z, 0, 0.35); else for (const s of [-1, 1]) ring(s * x, y, z, UP, 0);
}

/** 拉柄：貼在面板上的條狀手柄（捕捉鉤、緊急放輪、停機煞車），stripes 為黃黑相間 */
export function pull(k, w, color, [x, y, z], stripes = false, rz = 0) {
  k.frame([x, y, z], { rz }, () => {
    const m = k.mat(color, 0.55), b = k.mat(0x111111, 0.7);
    for (let i = 0; i < 6; i++) k.box(w / 6, 0.014, 0.014, stripes && i % 2 ? b : m, (i - 2.5) * w / 6, 0, 0.026);
    for (const s of [-1, 1]) k.box(0.006, 0.008, 0.026, k.mat(0x777f85, 0.4, 0.6), s * w * 0.36, 0, 0.012);
  });
}
