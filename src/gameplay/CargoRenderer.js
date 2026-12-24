/**
 * CargoRenderer.js — 貨艙內的棧板、離艙後的棧板與降落傘、橘紅色煙霧目標區與地面營地
 *
 * 只讀取 CargoSystem 的狀態，不影響計算。飛行中的物件以絕對世界座標計算，再減去浮動原點；
 * 貨艙內的棧板是飛機的子物件，沿機身軸向移動。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FX_LAYER, softDepthUniforms } from '../render/shaderPatches.js';
import { PUFF_FRAG, PUFF_VERT } from '../render/GroundWake.js';
import { canopyDiameter } from './CargoSystem.js';

const PUFFS = 420, GORES = 24, TAU = Math.PI * 2;
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** 可重現的亂數，營地每次相同 */
const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

/** 木箱、防水布與綁網的貼圖 */
function netTexture(base, net) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},${0.03 + 0.05 * ((i * 37) % 7) / 7})`; g.fillRect((i * 71) % 256, (i * 113) % 256, 30 + ((i * 53) % 60), 20 + ((i * 29) % 40)); }
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; for (const y of [85, 170]) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
  g.strokeStyle = net; g.lineWidth = 6; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** 單位傘衣（直徑 1，傘口在 y = 0）：24 片傘幅，橘白相間 */
function canopyGeometry() {
  const pos = [], col = [], idx = [], rows = 9, orange = new THREE.Color(0xf2581a), white = new THREE.Color(0xf4f2ec);
  for (let s = 0; s < GORES; s++) {
    const c = s % 4 < 2 ? white : orange, base = pos.length / 3;
    for (let j = 0; j <= rows; j++) for (let k = 0; k <= 2; k++) {
      const v = 0.1 + (0.9 * j) / rows, bulge = k === 1 ? 1.035 : 1, a = ((s + k / 2) / GORES) * TAU, r = 0.5 * Math.sin(v * 1.72) * bulge;      // 頂部留排氣孔；中線外鼓
      pos.push(Math.cos(a) * r, 0.36 * Math.cos(v * 1.72) + 0.054, Math.sin(a) * r); col.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < rows; j++) for (let k = 0; k < 2; k++) { const a = base + j * 3 + k; idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** 單位傘繩：傘口圓周 → 下方 1.05 倍直徑處的匯合點 */
function lineGeometry() {
  const p = [];
  for (let s = 0; s < GORES; s += 2) { const a = (s / GORES) * TAU; p.push(Math.cos(a) * 0.494, 0, Math.sin(a) * 0.494, 0, -1.05, 0); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
}

export class CargoRenderer {
  /** @param {THREE.Scene} scene @param {THREE.Texture} detail 雜訊貼圖 @param {(x:number, z:number)=>number} surface */
  constructor(scene, detail, surface) {
    this.scene = scene; this.surface = surface;
    this.system = null;
    this.stow = new THREE.Group(); this.world = new THREE.Group(); this.camp = new THREE.Group();
    this.world.visible = false; scene.add(this.world); this.world.add(this.camp);
    // 背光面的補光：布料透光與地面反光，亮度隨日照調整
    this.fill = [];
    const netted = (map) => { const m = new THREE.MeshStandardMaterial({ map, roughness: 0.88, emissive: 0xffffff, emissiveMap: map }); this.fill.push([m, 0.2]); return m; };
    this.crate = netted(netTexture('#9a8059', '#efe8d2')); this.gear = netted(netTexture('#63735a', '#e0d29a'));
    this.metal = new THREE.MeshStandardMaterial({ color: 0xaeb4b8, roughness: 0.4, metalness: 0.7 });
    this.silk = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, emissive: 0x6a5648 }); this.fill.push([this.silk, 0.6]);
    this.cord = new THREE.LineBasicMaterial({ color: 0xd8d4c8 });
    this.load = box(2.55, 2.0, 2.6, 0, 0.1, 0); this.base = box(2.74, 0.14, 2.85, 0, -1.0, 0); this.pack = box(1.1, 0.4, 1.1, 0, 1.3, 0);
    this.dome = canopyGeometry(); this.lines = lineGeometry();
    this.drops = [];
    this._puffs(detail);
  }

  _pallet(heavy) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.load, heavy ? this.gear : this.crate), new THREE.Mesh(this.base, this.metal), new THREE.Mesh(this.pack, this.crate));
    for (const m of g.children) m.castShadow = m.receiveShadow = true;
    return g;
  }

  /* ---------- 貨艙內 ---------- */
  attach(object) { this.bay = object.userData.rig?.cargo ?? null; this.stow.removeFromParent(); if (this.bay) object.add(this.stow); }
  detach() { this.stow.removeFromParent(); this.bay = null; }

  _stowed(system, inCockpit) {
    const list = system.active ? system.pallets : [];
    if (this._list !== list) {
      this._list = list; this.stow.clear();
      for (const p of list) this.stow.add(this._pallet(p.mass > 8000));
    }
    this.stow.visible = !!this.bay?.inside.visible || (!inCockpit && list.some((p) => p.sliding && !p.gone));
    if (!this.stow.visible) return;
    list.forEach((p, i) => { const m = this.stow.children[i]; m.visible = !p.gone; m.position.set(0, this.bay.floor + 1.14, -p.x); });
  }

  /* ---------- 空中與落地的棧板 ---------- */
  _drop(d) {
    const root = new THREE.Group(), pallet = this._pallet(d.mass > 8000), D = canopyDiameter(d.mass, d.chutes), chutes = [];
    root.add(pallet);
    for (let i = 0; i < d.chutes; i++) {
      const pivot = new THREE.Group(), dome = new THREE.Mesh(this.dome, this.silk), cords = new THREE.LineSegments(this.lines, this.cord);
      dome.castShadow = true; pivot.add(dome, cords); root.add(pivot);
      chutes.push({ pivot, dome, cords, a: (i / d.chutes) * TAU + 0.5, seed: i * 2.1 });
    }
    this.world.add(root);
    return { root, pallet, chutes, D, yaw: (-d.heading * Math.PI) / 180 };
  }

  _flying(system, dt, origin, time) {
    const { drops } = system;
    if (this._drops !== drops) { this._drops = drops; for (const v of this.drops) v.root.removeFromParent(); this.drops = []; }
    while (this.drops.length < drops.length) this.drops.push(this._drop(drops[this.drops.length]));
    drops.forEach((d, i) => {
      const v = this.drops[i], open = d.open, fall = d.landed ? Math.min(1, d.rest / 5) : 0, tumble = (1 - open) * Math.min(1, d.age * 1.4);
      v.root.position.set(d.e - origin.x, d.h, -d.n - origin.z);
      v.pallet.rotation.set(d.landed ? 0 : -0.7 * tumble + 0.07 * open * Math.sin(time * 1.3 + i), v.yaw, d.landed ? 0 : 0.05 * open * Math.sin(time * 1.1 + i * 2), 'YXZ');
      // 落地後傘衣洩氣，順風倒向一側
      const drift = Math.atan2(system.zone?.wind[1] ?? 1, -(system.zone?.wind[0] ?? 0)), soft = fall * fall * (3 - 2 * fall);
      for (const c of v.chutes) {
        const lean = v.chutes.length > 1 ? 0.36 : 0.03, breath = 1 + 0.03 * Math.sin(time * 2.4 + c.seed), stream = Math.min(1, Math.max(0, (d.age - 0.35) / 0.5)), w = v.D * (0.05 + 0.95 * open) * breath, h = v.D * (0.55 + 0.45 * open);
        c.pivot.visible = stream > 0;
        const tilt = lean * open + soft * (1.38 - lean), dir = c.a * (1 - soft) + (drift + (c.seed - 2) * 0.16) * soft;
        c.pivot.quaternion.setFromAxisAngle((this._axis ??= new THREE.Vector3()).set(Math.sin(dir), 0, -Math.cos(dir)), tilt);   // 傘頂朝 (cos, sin) 方向傾
        const reach = v.D * 1.05 * stream;
        (this._up ??= new THREE.Vector3()).set(0, 1, 0).applyQuaternion(c.pivot.quaternion);
        c.pivot.position.copy(this._up).multiplyScalar(reach); c.pivot.position.y += 1.3 * (1 - soft) - 0.2 * soft;
        c.dome.scale.set(w * (1 - 0.25 * soft), h * (1 - 0.86 * soft), w * (1 - 0.1 * soft)); c.dome.visible = open > 0.01 || stream > 0.2;
        c.cords.scale.set(w, reach / 1.05, w); c.cords.visible = soft < 0.7;
      }
    });
  }

  /* ---------- 目標區 ---------- */
  /** 地面標記與營地；zone 為 null 時移除 */
  _zone(zone) {
    this.zone = zone; this.campFill = [];
    this.camp.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.camp.clear(); this.puffs.forEach((q) => { q.life = 0; });
    if (!zone) return;
    const cx = zone.east, cz = -zone.north, snow = zone.id === 'snow', h = (zone.heading * Math.PI) / 180, fx = Math.sin(h), fz = -Math.cos(h), rnd = seeded(77);
    const flat = (m, y) => ({ color: m, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide, emissive: m, emissiveIntensity: y });
    const lay = (list, color, lift) => {                                   // 貼地的條帶：list 為 [x0, z0, x1, z1, 寬]
      const pos = [], idx = [];
      for (const [x0, z0, x1, z1, w] of list) {
        const l = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(l / 6)), ox = (-(z1 - z0) / l) * w * 0.5, oz = ((x1 - x0) / l) * w * 0.5, b = pos.length / 3;
        for (let i = 0; i <= n; i++) for (const s of [-1, 1]) { const x = x0 + ((x1 - x0) * i) / n + ox * s, z = z0 + ((z1 - z0) * i) / n + oz * s; pos.push(x, this.surface(cx + x, cz + z) - zone.ground + lift, z); }
        for (let i = 0; i < n; i++) { const a = b + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial(flat(color, 0.18))); m.receiveShadow = true; this.camp.add(m);
    };
    const ring = (r, w, n = 48) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU) * r, Math.sin((i / n) * TAU) * r, Math.cos(((i + 1) / n) * TAU) * r, Math.sin(((i + 1) / n) * TAU) * r, w]);
    lay([...ring(30, 3.5), ...ring(80, 2.5, 72)], 0xff5a14, 0.8);
    lay([[-14, -14, 14, 14, 5], [-14, 14, 14, -14, 5]], 0xff5a14, 0.9);
    if (!snow) lay(ring(55, 1.2, 60), 0xf2efe6, 0.8);

    // 營地在進場航線右側，不在飛越路徑正下方
    const groups = { cloth: [], accent: [], box: [], dark: [] }, put = (kind, g, along, side, turn = 0) => {
      const x = fx * along - fz * side, z = fz * along + fx * side;
      groups[kind].push(g.rotateY(turn).translate(x, this.surface(cx + x, cz + z) - zone.ground, z));
    };
    const tent = (w, l, hgt) => { const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(-w / 2, hgt * 0.5), new THREE.Vector2(0, hgt), new THREE.Vector2(w / 2, hgt * 0.5), new THREE.Vector2(w / 2, 0)]); return new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false }).translate(0, 0, -l / 2); };
    const dome = (r) => new THREE.SphereGeometry(r, 14, 7, 0, TAU, 0, Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const a = -60 + (i % 3) * 32 + rnd() * 6, s = 125 + Math.floor(i / 3) * 30 + rnd() * 6, turn = -h + (rnd() - 0.5) * 0.3;
      if (snow && i % 2) put('accent', dome(5 + rnd() * 2), a, s); else { put('cloth', tent(8, 14, 4.6), a, s, turn); put('dark', mergeGeometries([box(2.2, 2.7, 14.12, 0, 1.35, 0), box(8.08, 0.7, 1.1, 0, 1.4, -3.6), box(8.08, 0.7, 1.1, 0, 1.4, 3.6)]), a, s, turn); }
    }
    for (let i = 0; i < 14; i++) put('box', box(2.2, 1.6 + rnd(), 2.4, 0, 1, 0), 45 + rnd() * 30, 118 + rnd() * 34, rnd() * 3);
    for (const [a, s] of [[62, 172], [76, 176]]) { put('accent', box(2.6, 2.6, 9, 0, 2.2, 1), a, s, 0.4 - h); put('dark', box(2.5, 2.3, 2.6, 0, 2, -5), a, s, 0.4 - h); }     // 物資卡車
    put('dark', new THREE.CylinderGeometry(0.12, 0.16, 11, 8).translate(0, 5.5, 0), -20, 108);
    const tone = { snow: [0xf2efe6, 0xf0641e], river: [0xf2f1ea, 0x3f6f9e], desert: [0xcdb489, 0xe9e2cf] }[zone.id];
    const mats = { cloth: tone[0], accent: tone[1], box: 0x8b6c42, dark: 0x3b4146 };
    for (const [k, list] of Object.entries(groups)) if (list.length) { const flat = list.map((g) => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute('uv'); f.computeVertexNormals(); return f; }), m = new THREE.Mesh(mergeGeometries(flat), new THREE.MeshStandardMaterial({ color: mats[k], emissive: mats[k], roughness: 0.88 })); this.campFill.push([m.material, k === 'cloth' ? 0.3 : 0.2]); m.castShadow = m.receiveShadow = true; this.camp.add(m); }
    // 風向袋：指向下風處
    const sx = fx * -20 - fz * 108, sz = fz * -20 + fx * 108, sock = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.35, 5, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, -2.6).rotateX(-0.2), new THREE.MeshStandardMaterial({ color: 0xff6a1a, side: THREE.DoubleSide, roughness: 0.9 }));
    sock.position.set(sx, this.surface(cx + sx, cz + sz) - zone.ground + 10.6, sz); sock.rotation.y = Math.atan2(-zone.wind[1], zone.wind[0]); this.camp.add(sock);
  }

  _puffs(detail) {
    this.puffs = Array.from({ length: PUFFS }, () => ({ life: 0 })); this.debt = 0; this.head = 0;
    const g = (this.smoke = new THREE.BufferGeometry());
    this.pos = new Float32Array(PUFFS * 3); this.col = new Float32Array(PUFFS * 4); this.size = new Float32Array(PUFFS * 2);
    for (const [name, a, n] of [['position', this.pos, 3], ['aColor', this.col, 4], ['aSize', this.size, 2]]) g.setAttribute(name, new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { ...softDepthUniforms, uDetail: { value: detail }, uPixels: { value: 720 } };
    this.plume = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.plume.frustumCulled = false; this.plume.layers.set(FX_LAYER); this.plume.renderOrder = 1; this.plume.visible = false;
    this.scene.add(this.plume);
  }

  /** 煙霧隨高度受風帶動，愈高愈淡愈大 */
  _smoke(zone, dt, eye, light, pixels) {
    const step = (dt2) => {
      this.debt += 17 * dt2;
      for (; this.debt > 1; this.debt--) {
        const q = this.puffs[(this.head = (this.head + 1) % PUFFS)], a = Math.random() * TAU, r = 5 * Math.sqrt(Math.random());
        q.max = q.life = 19 + 5 * Math.random(); q.x = zone.east + Math.cos(a) * r; q.z = -zone.north + Math.sin(a) * r; q.y = zone.ground + 1;
        q.vy = 11 + 4 * Math.random(); q.wob = Math.random() * TAU; q.rot = Math.random() * TAU; q.hot = 0.5 + 0.62 * Math.random(); q.big = 0.65 + 0.7 * Math.random();
      }
      for (const q of this.puffs) {
        if (q.life <= 0) continue;
        q.life -= dt2; const age = q.max - q.life, k = 0.5 + 0.4 * Math.min(1, (q.y - zone.ground) / 120);
        q.vy += (5 - q.vy) * Math.min(1, dt2 * 0.3);
        q.x += (zone.wind[1] * k + 1.8 * Math.sin(q.wob + age * 0.7)) * dt2; q.z += (-zone.wind[0] * k + 1.8 * Math.cos(q.wob * 1.7 + age * 0.6)) * dt2; q.y += q.vy * dt2;
      }
    };
    if (!this.puffs.some((q) => q.life > 0)) for (let i = 0; i < 80; i++) step(0.25);      // 開場時煙柱已成形
    step(dt);
    let n = 0;
    for (const q of this.puffs) {
      if (q.life <= 0) continue;
      const age = 1 - q.life / q.max, o = n * 3, c = n * 4;
      this.pos[o] = q.x - eye.x; this.pos[o + 1] = q.y - eye.y; this.pos[o + 2] = q.z - eye.z;
      this.col[c] = 1.02 * light.r * q.hot; this.col[c + 1] = (0.27 + 0.16 * age) * light.g * q.hot; this.col[c + 2] = (0.05 + 0.14 * age) * light.b; this.col[c + 3] = 0.6 * Math.min(1, age * 14) * (1 - age) ** 1.1;
      this.size[n * 2] = (8 + 44 * age ** 0.75) * q.big; this.size[n * 2 + 1] = q.rot + age;
      n++;
    }
    this.uniforms.uPixels.value = pixels; this.smoke.setDrawRange(0, n);
    for (const a of ['position', 'aColor', 'aSize']) this.smoke.attributes[a].needsUpdate = true;
  }

  update(system, dt, time, origin, eye, light, pixels, inCockpit) {
    if (this.bay) this._stowed(system, inCockpit);
    const zone = system.zone;
    if ((this.zone?.id ?? null) !== (zone?.id ?? null)) this._zone(zone);
    this.world.visible = !!zone || system.drops.length > 0;
    this.plume.visible = !!zone && Math.hypot(eye.x - zone.east, eye.z + zone.north) < 40000;
    if (zone) this.camp.position.set(zone.east - origin.x, zone.ground, -zone.north - origin.z);
    const glow = Math.max(light.r, light.g, light.b);
    for (const [m, v] of this.fill) m.emissiveIntensity = v * glow;
    for (const [m, v] of this.campFill ?? []) m.emissiveIntensity = v * glow;
    this._flying(system, dt, origin, time);
    if (this.plume.visible) this._smoke(zone, dt, eye, light, pixels);
  }
}
